<?php
$stage = $argv[1];
chdir(__DIR__);
$_SERVER['HTTP_HOST']='fixture.invalid';
$_SERVER['SERVER_NAME']='fixture.invalid';
$_SERVER['REQUEST_URI']='/wp-admin/index.php';
$_SERVER['REQUEST_METHOD']='GET';
$_SERVER['SERVER_PORT']='80';
define('WP_ADMIN', true);
if ($stage==='install') define('WP_INSTALLING', true);
require_once 'wp-load.php';
require_once ABSPATH.'wp-admin/includes/admin.php';
add_filter('pre_wp_mail', '__return_true');
function result($key, $value) { echo $key,' ',json_encode($value, JSON_THROW_ON_ERROR),"\n"; }
function ensure($condition, $message) { if (!$condition) throw new Exception($message); }
function activate_test_plugin($slug) {
    $result = activate_plugin($slug);
    if (is_wp_error($result)) throw new Exception($result->get_error_message());
    ensure(is_plugin_active($slug),'Inactive plugin after activation');
}
if ($stage==='install') {
    require_once ABSPATH.'wp-admin/includes/upgrade.php';
    wp_install('Fixture','fixture','user@example.test',0,'',wp_generate_password(32));
    result('environment',[$wp_version,PHP_VERSION,$wpdb->db_version()]);
    exit;
}
wp_set_current_user(1);
if ($stage==='activate') {
    activate_test_plugin('zero-bs-crm/ZeroBSCRM.php');
    exit;
}
global $zbs;
if ($stage==='contacts') {
    ensure(is_plugin_active('zero-bs-crm/ZeroBSCRM.php'),'CRM not loaded');
    $keys=zeroBSCRM_extensions_free(true);
    result('free',$keys);
    result('enabled',array_values(array_filter($keys, 'zeroBSCRM_isExtensionInstalled')));
    global $jpcrm_core_extension_setting_map;
    result('mapping',$jpcrm_core_extension_setting_map);
    ensure(count($keys)===14 && !array_diff($keys,array_keys($jpcrm_core_extension_setting_map)), 'Unexpected set of registered free modules');
    result('unmapped',array_diff(array_keys($jpcrm_core_extension_setting_map),$keys));
    $flags=[];
    foreach (array_merge(['defaultstatus','feat_custom_fields','easyaccesslinks','portal_hidefields'],array_values($jpcrm_core_extension_setting_map)) as $key) {
        $flags[$key]=$zbs->settings->get($key);
    }
    result('flags',$flags);
    $all=$zbs->settings->getAll();
    result('coreKeys', array_keys($all));
    result('quoteTemplateCount',count((array)($all['quotes_default_templates']??[])));
    result('initialStatuses',$all['customisedfields']['customers']['status']??null);
    $pairs=[];
    foreach(array_keys(wp_roles()->roles) as $role) {
        $id=wp_insert_user(['user_login'=>sanitize_key('test_'.$role), 'user_pass'=>wp_generate_password(32),'role'=>$role]);
        ensure(!is_wp_error($id),'Could not create role fixture');
        wp_set_current_user($id);
        $pairs[$role]=[zeroBSCRM_permsViewCustomers(),zeroBSCRM_permsCustomers()];
    }
    result('roles',$pairs);
    wp_set_current_user(1);
    ensure($pairs['editor']===[false,false] && $pairs['zerobs_admin']===[true,true],'Unexpected role result');
    $toggles=[];
    foreach ($keys as $module) {
        $initial=zeroBSCRM_isExtensionInstalled($module);
        if ($initial) jpcrm_uninstall_core_extension($module);
        else jpcrm_install_core_extension($module);
        $changed=zeroBSCRM_isExtensionInstalled($module);
        if ($initial) jpcrm_install_core_extension($module);
        else jpcrm_uninstall_core_extension($module);
        $toggles[$module]=[$initial,$changed,zeroBSCRM_isExtensionInstalled($module)];
        ensure($initial!==$changed && $initial===$toggles[$module][2],'Toggle did not round-trip');
    }
    result('toggleThenRestore',$toggles);
    $contacts=$zbs->DAL->contacts;
    $add=function($first,$email,$id=-1) use ($contacts) {
        return $contacts->addUpdateContact(['id'=>$id,'data'=>['email'=>$email,'fname'=>$first,'status'=>'Lead']]);
    };
    $a=$add('First','first@example.test');
    ensure(is_numeric($a) && $a>0,'No contact');
    $repeat=$add('Repeated','first@example.test');
    $after=$contacts->getContact($a);
    $b=$add('Second','second@example.test');
    $collision=$add('Second','first@example.test',$b);
    $change=$add('First','new@example.test',$a);
    $reuse=$add('Third','first@example.test');
    $blank1=$add('NoMailOne','');
    $blank2=$add('NoMailTwo','');
    result('contacts',[$a,$repeat,$after['fname']??null,$b,$collision,$change,$reuse,$blank1,$blank2]);
    $count=count($contacts->getContacts(['perPage'=>50]));
    result('finalCount',$count);
    ensure($count===5 && $a==$repeat && $after['fname']==='Repeated' && $collision===false
        && $change==$a && $reuse!=$a && $blank1!=$blank2,'Check changed reference contact behavior');
    exit;
}
if ($stage==='woo_activate') {
    jpcrm_install_core_extension('mailpoet');
    jpcrm_install_core_extension('givewp');
    activate_test_plugin('woocommerce/woocommerce.php');
    if (!zeroBSCRM_isExtensionInstalled('woo-sync')) zeroBSCRM_extension_install_woo_sync();
    exit;
}
// Observe the first request after activation separately from a subsequent order.
if (in_array($stage,['initialize','orders','hpos'],true)) {
    $handler=Automattic\JetpackCRM\Woo_Sync_Background_Sync::instance();
    $hook=has_action('woocommerce_order_status_changed',[$handler,'add_update_from_woo_order']);
    result('hookAndMigration',[$hook,(bool)get_option('jpcrm_woosync_52_mig')]);
    if ($stage==='initialize') {
        $mail=$zbs->modules->mailpoet??null;
        result('optionalModules',[(bool)$mail,isset($zbs->modules->givewp)]);
        if ($mail) {
            result('mailSettingsInitialized',isset($mail->settings));
            // The MailPoet service plugin is absent. Compare only the bundled default array.
            $mailSettings=require WP_PLUGIN_DIR.'/zero-bs-crm/modules/mailpoet/includes/jpcrm-mailpoet-default-settings.php';
            result('mailDefaultKeys',array_keys($mailSettings));
            result('mailDefaults',[$mailSettings['import_lists'],$mailSettings['delete_action'],$mailSettings['tag_with_tags'],$mailSettings['autolog_changes']]);
        }
        jpcrm_uninstall_core_extension('givewp');
        jpcrm_uninstall_core_extension('mailpoet');
        exit;
    }
    ensure($hook!==false,'Order status hook not registered after initialization');
    ensure($wpdb->get_var("SHOW TABLES LIKE 'wp_woocommerce_attribute_taxonomies'")==='wp_woocommerce_attribute_taxonomies','Missing WooCommerce attribute table after activation');
    result('woo',[WC_VERSION,class_exists('Automattic\\JetpackCRM\\Woo_Sync_Background_Sync')]);
    $bridge=$zbs->modules->woosync;
    result('wooKeys',array_keys($bridge->get_settings()));
    $job=Automattic\JetpackCRM\Woo_Sync_Background_Sync::instance();
    result('config',[jpcrm_woosync_is_hpos_enabled(), $job->verify_ready_mode(), array_keys($bridge->get_active_sync_sites()),$bridge->settings->get('wcinv'),$bridge->settings->get('auto_trash'),$bridge->settings->get('auto_delete')]);
    ensure(jpcrm_woosync_is_hpos_enabled()===($stage==='hpos'),'Expected order storage mode was not active');
    ensure($job->verify_ready_mode() && isset($bridge->get_active_sync_sites()['local']),'Missing local sync site');
    $bridge->settings->update('wcinv',1);
    foreach (['change_status','do_nothing','hard_delete_and_log'] as $policy) {
        $bridge->settings->update('auto_trash',$policy);
        $bridge->settings->update('auto_delete',$policy);
        result('policy',$policy);
        $product=new WC_Product_Simple();
        $product->set_name('Reference product');
        $product->set_regular_price('60.00');
        $product->save();
        $order=wc_create_order();
        ensure(!is_wp_error($order),'Cannot create order');
        $order->set_billing_first_name('Customer');
        $order->set_billing_email('order'.$order->get_id().'@example.test');
        $order->set_currency('USD');
        $order->add_product($product);
        $order->calculate_totals();
        $order->set_status('processing');
        $order->save();
        $number=$order->get_order_number();
        $id=$order->get_id();
        $tx=(int)$bridge->get_transaction_from_order_num($number,'',true);
        result('autoSync',[$number,$tx]);
        ensure($tx>0,'Status transition did not sync the order');
        $first=$tx;
        $job->add_update_from_woo_order($id);
        $tx=(int)$bridge->get_transaction_from_order_num($number,'',true);
        ensure($tx===$first,'Resync changed transaction identity');
        $invoice=(int)$zbs->DAL->transactions->get_transaction_invoice_id($tx);
        ensure($invoice>0,'No linked invoice');
        $observe=function($phase)use($tx,$invoice,$zbs,$policy) {
            $txn=$zbs->DAL->transactions->getTransaction($tx);
            $inv=$zbs->DAL->invoices->getInvoice($invoice);
            $states=[$txn['status']??null,$inv['status']??null];
            result($phase,[$tx,$states[0],$invoice,$states[1]]);
            $expected=['Processing','Paid'];
            if ($phase!=='resync' && $policy==='hard_delete_and_log') $expected=[null,null];
            if (in_array($phase,['trash','delete','replay'],true) && $policy==='change_status') $expected=['Deleted','Deleted'];
            ensure($states===$expected,'Unexpected CRM states at '.$phase);
        };
        $observe('resync');
        $order->delete(false);
        $observe('trash');
        $trashed=wc_get_order($id);
        ensure($trashed && $trashed->get_status()==='trash','Not trashed');
        $trashed->set_status('processing');
        $trashed->save();
        $observe('restore');
        $restored=(int)$bridge->get_transaction_from_order_num($number,'',true);
        result('restoredTransaction',$restored);
        ensure($restored>0,'No active projection after recovery');
        $trashed->delete(true);
        $observe('delete');
        ensure(!wc_get_order($id),'Order still exists after permanent deletion');
        try {
            $job->woocommerce_order_deleted($id);
            result('simulatedDuplicate','returned');
        } catch (TypeError $error) {
            result('simulatedDuplicate','TypeError');
        }
        $job->add_update_from_woo_order($id);
        $observe('replay');
        $remaining=(int)$bridge->get_transaction_from_order_num($number,'',true);
        result('remainingTransaction',$remaining);
        ensure($remaining===($policy==='hard_delete_and_log' ? 0 : $tx),'Unexpected remaining identity');
    }
    $bridge->settings->update('auto_trash','change_status');
    $bridge->settings->update('auto_delete','change_status');
    $bridge->settings->update('wcinv',0);
    if ($stage==='orders') {
        update_option('woocommerce_custom_orders_table_enabled','yes');
    }
}
